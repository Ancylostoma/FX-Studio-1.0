import { z } from 'zod';
import type { Mission } from '../../generated/prisma/client.ts';
import { MISSION_OVER, SITE_LEVELS, STEP_KINDS, TIDY, type SiteLevel, type StepKind, type Tidy } from '@marla/shared';
import { prisma } from '../../db.ts';
import { askJson } from '../../ai/complete.ts';
import { aboutHer } from '../about.ts';
import { permissionsOf } from '../../connectors/base.ts';
import { list, shape, str } from '../ads.ts';
import { groupHome, groupUrl } from '../communities.ts';
import { groupsNamed, meant, plain, speaksOfSeveral, wordsOf } from '../groupNames.ts';
import { asksForWhatsapp, meansWhatsapp, mentionsTelegram, mentionsWhatsapp, opensUnread, onlyStatus, ordersCampaign, ordersMessage, ordersStatus, ordersTelegram, speaksOfCampaign, speaksOfChats, speaksOfStatus, wantsStatus } from '../intent.ts';
import { asksForMessages, asksForMore, CHATS_URL, FACEBOOK, inMessenger, levelAllows, mayMeanMessages, noAutomation, privateInFacebook, siteOf, WHATSAPP } from '../sites.ts';
import { MAX_RECIPIENTS } from '../whatsapp.ts';
import { channelsOf, channelTo, MAX_PLACES, POSTS, stepFor, usualPlaces, type Channel } from './places.ts';

/* Turns what the person asked for into a list of steps taken from a closed catalogue.
 * The model proposes; the rules below decide what is possible, how far each step goes and what is not. */

export const GATHER_SOURCES = ['tasks', 'groups', 'group_posts', 'ads', 'documents', 'connectors', 'approvals', 'notifications', 'schedules', 'missions'] as const;
export type GatherSource = (typeof GATHER_SOURCES)[number];
export const SAVE_AS = ['draft', 'tasks', 'groups'] as const;

/** Where Facebook lists the groups that a person is in. */
export const MY_GROUPS_URL = 'https://www.facebook.com/groups/joins/';
/** Groups that are opened for one request, however many have that name. The limit for the day comes on top. */
export const MAX_GROUPS = 40;

export interface StepInput {
  instructions?: string;
  sources?: GatherSource[];
  connectorId?: string;
  url?: string;
  site?: string;
  topics?: string[];
  place?: string;
  saveAs?: (typeof SAVE_AS)[number];
  /** Groups to read, known only by a word of their name until the person's list has been read. */
  groups?: string;
  /** The person's chats in Messenger, which have a permission of their own. */
  messages?: boolean;
  /** WhatsApp: the chats, by the name or the number that the person said. To write to, or to put in order, only one. */
  chats?: string[];
  /** WhatsApp: words to look for in all the chats. */
  find?: string[];
  /** WhatsApp: open also the ones that are not read yet. */
  unread?: boolean;
  /** WhatsApp: the message, if it is known since the beginning. Otherwise it is written from what the other steps found. */
  say?: string;
  tidy?: Tidy;
  /** By hand: whether what the person sees there is needed for the next steps. */
  capture?: boolean;
  /**
   * Where to publish. With only a name, a step before this one (choose_group) finds out which group it is, and asks
   * if there are several. `all`: they spoke of all the ones that are called like that. `guess`: nobody named any, and
   * this one is what the model thought.
   */
  to?: { type: 'facebook_group' | 'facebook_profile' | 'facebook_page' | 'telegram_channel'; id?: string; name?: string; url?: string; connectorId?: string; all?: boolean; guess?: string };
  /** A campaign that is always shown before it goes out: they asked for that, or `guess`, the places are Juanita's idea. */
  ask?: true | 'guess';
}
export interface PlannedStep {
  kind: StepKind;
  title: string;
  level: SiteLevel | 'manual';
  input: StepInput;
}
export interface Unsupported {
  what: string;
  why: string;
  instead: string;
}
export interface Plan {
  title: string;
  understanding: string;
  steps: PlannedStep[];
  unsupported: Unsupported[];
}

export const MAX_STEPS = 10;

const word = z.string().trim().catch('');
const answer = z.object({
  title: z.string().trim().min(1),
  understanding: z.string().trim().min(1),
  steps: z
    .array(
      z.object({
        kind: z.string(),
        title: word,
        instructions: word,
        url: word,
        level: word,
        sources: z.array(z.string()).catch([]),
        connector: word,
        topics: z.array(z.string()).catch([]),
        place: word,
        save_as: word,
        chats: z.array(z.string()).catch([]),
        message: word,
        action: word,
      }),
    ), // none, when nothing of it can be done: if one were compulsory, the model would make it up
  unsupported: z.array(z.object({ what: z.string(), why: word, instead: word })).catch([]),
});
const oneOf = (values: readonly string[]) => ({ type: 'string', enum: [...values] });
const ANSWER = shape({
  title: str,
  understanding: str,
  steps: list(shape({ kind: oneOf(STEP_KINDS.filter((k) => k !== 'choose_group' && k !== 'campaign')), title: str, instructions: str, url: str, level: oneOf(['', ...SITE_LEVELS]), sources: list(oneOf(GATHER_SOURCES)), connector: str, topics: list(str), place: str, save_as: oneOf(['', ...SAVE_AS]), chats: list(str), message: str, action: oneOf(['', ...TIDY]) })),
  unsupported: list(shape({ what: str, why: str, instead: str })),
});

const step = (s: Partial<Record<'kind' | 'title' | 'instructions' | 'url' | 'level' | 'connector' | 'place' | 'save_as' | 'message' | 'action', string>> & { sources?: string[]; topics?: string[]; chats?: string[] }) => ({
  kind: '', title: '', instructions: '', url: '', level: '', sources: [], connector: '', topics: [], place: '', save_as: '', chats: [], message: '', action: '', ...s,
});

const SYSTEM = `Eres la planificadora de Juanita, una asistente personal. Conviertes un encargo en un plan corto de pasos (7 como mucho). No haces el trabajo: solo el plan.

Tipos de paso, y no hay otros:
- gather: reunir datos que Juanita ya tiene. sources: tasks (tareas), groups (grupos de Facebook guardados), group_posts (publicaciones de grupos guardadas), ads (anuncios), documents, connectors, approvals (aprobaciones pendientes), notifications, schedules, missions (encargos).
- check: revisar un servicio conectado. connector: su código (c1, c2…).
- browse: Juanita abre UNA web en el navegador y trabaja en ella. url: dirección completa con https://. level: read (solo leer), prepare (rellenar un formulario sin enviarlo) o execute (pulsar botones; cada uno pide aprobación). instructions: qué buscar o hacer allí. Para leer grupos de Facebook de la persona deja url vacía y pon en place el nombre del grupo, o la palabra que tienen en el nombre: Juanita abre todos los que la llevan, aunque sean muchos, con UN solo browse. Para todos sus grupos, place: "todos".
- by_hand: algo que hace la persona. url: qué abrir. instructions: qué hacer allí, en segunda persona.
- compare_groups: comparar grupos de Facebook encontrados en pasos anteriores con los que la persona ya tiene. topics: temas. place: lugar.
- think: analizar, comparar, clasificar, resumir o redactar con los datos de los pasos anteriores. instructions: qué escribir.
- save: guardar el resultado del paso anterior en Juanita. save_as: draft (borrador), tasks (tareas) o groups (lista de grupos para unirse).
- my_groups: abrir en Facebook la lista de grupos de la persona y apuntarlos. Solo si pide actualizar esa lista: si falta un grupo, Juanita la mira sola.
- publish_page: publicar en una Página de Facebook conectada el texto del último think. connector: su código (c1…).
- publish_facebook: publicar en un grupo donde la persona ya está, o en su perfil, el texto del último think con las fotos que adjuntó. connector: el código del grupo (g1, g2…) o "perfil". place: las palabras con las que la persona nombró el grupo, tal como las dijo. Si dio un enlace, url. Un paso por cada sitio.
- publish_telegram: publicar en un canal de Telegram de la persona, con las fotos que adjuntó. connector: el código del canal (t1, t2…). Juanita escribe el texto: no hace falta un think antes. Un paso por cada canal.
- read_whatsapp: mirar el WhatsApp de la persona y contestarle lo que preguntó. chats: los nombres o teléfonos de los chats que nombra, tal como los dijo; vacío para ver la lista y quién ha escrito. topics: palabras que pide buscar en todos sus chats. instructions: qué quiere saber. Ya trae el resumen: no hace falta un think después.
- send_whatsapp: mandar UN mensaje de WhatsApp a UNA persona o grupo que ella nombra. chats: a quién, con su nombre o teléfono tal como lo dijo. message: el texto que le llega, escrito para quien lo recibe. Si el texto depende de lo que se lea antes, message vacío e instructions con lo que tiene que decir. Las fotos adjuntas van incluidas. Un paso por cada destinatario.
- status_whatsapp: subir UN estado al WhatsApp de la persona, con texto, con las fotos adjuntas o con las dos cosas. message: el texto del estado, si lo dio o si basta con lo que dijo (400 caracteres como mucho). Si depende de lo que se lea antes, message vacío e instructions con lo que tiene que decir. Si solo quiere subir la foto, los dos vacíos. Si describe el texto («un signo de interrogación», «un corazón»), pon el signo: «?», «❤️». Un solo paso por encargo, y ninguno antes para abrir WhatsApp ni para mirar los chats.
- tidy_whatsapp: ordenar UN chat de WhatsApp. chats: cuál. action: archive (archivar), pin o unpin (fijar), mute o unmute (silenciar), read o unread (marcar como leído o no leído).

Reglas:
- El encargo es una orden y Juanita la cumple sola: abre ella las páginas. No le pidas a la persona que abra, lea ni pegue nada que se pueda hacer con browse.
- Facebook se lee con browse y level read: sus grupos (place), una publicación (su enlace), sus avisos (https://www.facebook.com/notifications), su inicio (https://www.facebook.com/) o la búsqueda de grupos nuevos (https://www.facebook.com/search/groups/?q=…). Nunca prepare ni execute.
- «Los grupos de Revolico», «los de ventas», «mis grupos de Holguín» son grupos de Facebook de la persona que llevan esa palabra en el nombre: un browse con place. No es la web revolico.com, salvo que diga la web, la página o sus anuncios de Revolico.
- La gente no dice el nombre entero. «El grupo de Pokémon» es el grupo de la persona que lleva esa palabra, aunque se llame Pokémon Latinoamérica. Nunca pidas el nombre exacto ni lo pongas en unsupported: si hay varios, Juanita pregunta cuál.
- Si pregunta por comentarios, respuestas o avisos nuevos: un browse de sus avisos, que dicen quién comentó en lo suyo; un browse de los grupos que nombre; y un think final que diga qué hay nuevo, de quién, en qué grupo y a qué conviene contestar.
- Unirse a grupos, comentar, reaccionar y escribir mensajes en Facebook lo hace la persona. Si lo pide, un by_hand al final; si no lo pide, no lo pongas.
- publish_facebook y publish_page: solo si el encargo pide publicar. Justo antes va un think que escribe SOLO el texto final de la publicación. Si pide leer antes en qué está la gente, el browse va primero.
- Una campaña, o el mismo anuncio en varios sitios: SOLO un paso por cada sitio que nombre (publish_telegram, publish_page, publish_facebook, status_whatsapp), sin think: Juanita escribe un texto distinto para cada uno y lo enseña junto. En status_whatsapp deja message vacío, salvo que dé un texto para su estado. Si no dice dónde, steps va vacío y Juanita elige los sitios.
- Mensajes de Messenger: un browse con url https://www.facebook.com/messages/ y level read, solo si el encargo habla de mensajes. No leas otra página en su lugar. Contestar lo hace la persona: si lo pide, un think que escriba las respuestas para copiar. Si además habla de comentarios, esos no están en Messenger: otro browse, de sus avisos.
- Si nada de lo que pide se puede hacer, steps va vacío y unsupported dice por qué. No añadas pasos que no pidió.
- WhatsApp: solo con read_whatsapp, send_whatsapp, status_whatsapp y tidy_whatsapp, nunca con browse ni by_hand. Si pide mandarle algo a alguien y no dice por dónde, es por WhatsApp. send_whatsapp solo si pide escribir o contestar; «mira quién me escribió» es solo read_whatsapp.
- En WhatsApp, «dile a Ana que llego tarde» es message «Llego tarde.», no «Ana, dice que llega tarde». No añadas saludos, datos ni promesas que la persona no dio.
- Escribir a todos los contactos o a muchas personas, llamar, borrar mensajes o chats, bloquear, unirse a grupos, crearlos o dejarlos, ver o contestar los estados de otros, borrar un estado, elegir quién lo ve y los ajustes de WhatsApp: unsupported, eso lo hace la persona. «Mi estado» es el de WhatsApp, salvo que diga Facebook: status_whatsapp, nunca publish_facebook. Mandarlo más tarde o a una hora: también unsupported, porque Juanita lo manda en el momento.
- Instagram y la web de Revolico: nunca browse. Usa by_hand y pide lo que la persona vea allí.
- No inventes direcciones: usa solo webs que la persona nombre, sitios autorizados o servicios muy conocidos.
- Si falta algo o no se puede hacer, dilo en unsupported con el motivo y qué se puede hacer en su lugar.
- Antes de think o save tiene que haber un paso que traiga datos, salvo que el encargo ya los traiga.
- Los campos que no uses van vacíos. Escribe en el idioma del encargo.

Ejemplo 1. Encargo: «Busca grupos de Facebook de compraventa en Holguín, mira en cuáles no estoy y hazme una lista para unirme».
${JSON.stringify({
  title: 'Grupos de compraventa en Holguín',
  understanding: 'Quieres encontrar grupos de compraventa de Holguín en los que todavía no estás y tener una lista ordenada para unirte.',
  steps: [
    step({ kind: 'browse', title: 'Buscar los grupos en Facebook', url: 'https://www.facebook.com/search/groups/?q=compraventa%20Holgu%C3%ADn', level: 'read', instructions: 'Apunta los grupos que salen, con su nombre, su enlace y cuánta gente tienen.' }),
    step({ kind: 'compare_groups', title: 'Comparar con los grupos que ya tienes', topics: ['compraventa', 'ventas', 'anuncios'], place: 'Holguín' }),
    step({ kind: 'save', title: 'Guardar la lista para unirte', save_as: 'groups' }),
  ],
  unsupported: [{ what: 'Unirme sola a los grupos', why: 'Facebook no permite que un programa se una por ti.', instead: 'Te dejo la lista con enlaces: abres cada grupo y pulsas Unirte.' }],
})}

Ejemplo 2. Encargo: «Mira en tiendaejemplo.com qué lavadoras hay y cuánto cuestan, y hazme un resumen».
${JSON.stringify({
  title: 'Lavadoras en tiendaejemplo.com',
  understanding: 'Quieres saber qué lavadoras vende tiendaejemplo.com y a qué precio.',
  steps: [
    step({ kind: 'browse', title: 'Buscar las lavadoras', url: 'https://tiendaejemplo.com/', level: 'read', instructions: 'Encuentra las lavadoras a la venta. Apunta modelo, precio y enlace de cada una.' }),
    step({ kind: 'think', title: 'Resumir y comparar', instructions: 'Resume las lavadoras encontradas, de la más barata a la más cara, con su precio y enlace.' }),
  ],
  unsupported: [],
})}

Ejemplo 3. Encargo: «Entra en mi grupo Ventas Holguín, mira qué busca la gente y publica mi oferta de lavadoras a 250 USD, teléfono 5550000». Grupos donde ya está: g1 = Ventas Holguín (https://www.facebook.com/groups/ventasholguin).
${JSON.stringify({
  title: 'Ofrecer lavadoras en Ventas Holguín',
  understanding: 'Quieres que mire qué busca la gente en Ventas Holguín y que publique allí tu oferta de lavadoras a 250 USD.',
  steps: [
    step({ kind: 'browse', title: 'Leer qué busca la gente', url: 'https://www.facebook.com/groups/ventasholguin', level: 'read', instructions: 'Lee las últimas publicaciones. Apunta qué piden sobre lavadoras y electrodomésticos.' }),
    step({ kind: 'think', title: 'Escribir la publicación', instructions: 'Escribe SOLO el texto final de la oferta de lavadoras a 250 USD, teléfono 5550000, pensando en lo que la gente pide.' }),
    step({ kind: 'publish_facebook', title: 'Publicar en Ventas Holguín', connector: 'g1' }),
  ],
  unsupported: [],
})}

Ejemplo 4. Encargo: «Haz una revisión de los grupos de Revolico por si hay comentarios nuevos».
${JSON.stringify({
  title: 'Comentarios nuevos en los grupos de Revolico',
  understanding: 'Quieres que mire tus grupos de Facebook que se llaman Revolico y te diga si hay comentarios nuevos.',
  steps: [
    step({ kind: 'browse', title: 'Mirar tus avisos', url: 'https://www.facebook.com/notifications', level: 'read', instructions: 'Busca avisos de comentarios o respuestas en publicaciones de la persona en grupos de Revolico. Apunta quién, en qué grupo y qué dice.' }),
    step({ kind: 'browse', title: 'Leer los grupos de Revolico', place: 'Revolico', level: 'read', instructions: 'Lee las últimas publicaciones y sus comentarios. Apunta los comentarios nuevos y las preguntas sin contestar.' }),
    step({ kind: 'think', title: 'Decir qué hay nuevo', instructions: 'Di si hay comentarios nuevos: de quién, en qué grupo, qué dice y a cuáles conviene contestar. Si no hay, dilo claramente.' }),
  ],
  unsupported: [],
})}

Ejemplo 5. Encargo: «Mira en WhatsApp qué me dijo Marta del pedido y dile a Luis que mañana paso por la tienda».
${JSON.stringify({
  title: 'El pedido de Marta y aviso a Luis',
  understanding: 'Quieres saber qué te dijo Marta del pedido por WhatsApp y avisar a Luis de que mañana pasas por la tienda.',
  steps: [
    step({ kind: 'read_whatsapp', title: 'Leer el chat de Marta', chats: ['Marta'], instructions: 'Qué dijo del pedido: qué quiere, cuándo y si espera respuesta.' }),
    step({ kind: 'send_whatsapp', title: 'Avisar a Luis', chats: ['Luis'], message: 'Luis, mañana paso por la tienda.' }),
  ],
  unsupported: [],
})}`;

/** What Juanita has at hand, so that the plan only counts on things that exist. */
async function surroundings(userId: string) {
  const [connectors, sites, groups, devices, posts] = await Promise.all([
    prisma.connectorAccount.findMany({ where: { userId, status: { in: ['connected', 'demo', 'error'] } }, orderBy: { createdAt: 'asc' } }),
    prisma.sitePermission.findMany({ where: { userId } }),
    prisma.facebookGroup.findMany({ where: { userId }, orderBy: { createdAt: 'asc' } }),
    prisma.browserDevice.count({ where: { userId, revokedAt: null } }),
    prisma.publication.findMany({ where: { userId, postUrl: { not: null } }, orderBy: { publishedAt: { sort: 'desc', nulls: 'last' } }, take: 10 }),
  ]);
  const usable = connectors.filter((c) => c.type !== 'telegram' && permissionsOf(c).read && permissionsOf(c).ai);
  const channels = await channelsOf(userId);
  const members = groups.filter((g) => g.membership === 'member');
  const mine = members.slice(0, 60);
  return {
    usable,
    channels,
    mine,
    members,
    // The list of groups is looked at again once a day: a group that they joined yesterday is also theirs.
    fresh: (await prisma.missionStep.count({ where: { kind: 'my_groups', status: 'completed', finishedAt: { gt: new Date(Date.now() - 86400_000) }, mission: { userId } } })) > 0,
    text: [
      `Servicios conectados: ${usable.map((c, i) => `c${i + 1} = ${c.label} (${c.type}${permissionsOf(c).action ? ', admite acciones' : ''})`).join('; ') || 'ninguno'}`,
      `Canales de Telegram suyos: ${channels.map((c, i) => `t${i + 1} = ${c.ai ? c.name : 'su canal'}`).join('; ') || 'ninguno conectado'}`,
      `Webs autorizadas para browse: ${sites.map((s) => `${s.site} (${s.level})`).join(', ') || 'ninguna todavía; se puede pedir permiso para una'}`,
      `Grupos de Facebook donde ya está: ${mine.map((g, i) => `g${i + 1} = ${g.name} (${g.url})`).join('; ') || 'ninguno apuntado todavía'}`,
      ...(posts.length ? [`Publicaciones suyas que ya salieron: ${posts.map((p) => `«${p.text.replace(/\s+/g, ' ').slice(0, 50)}» en ${p.destinationName ?? 'Facebook'} (${p.postUrl})`).join('; ')}`] : []),
      `Grupos por unirse: ${groups.filter((g) => g.membership !== 'member').length}`,
      `Navegador con la extensión: ${devices ? 'sí' : 'no conectado todavía'}`,
      `Fecha: ${new Date().toISOString().slice(0, 10)}`,
    ].join('\n'),
  };
}

/** What was asked for. If the assistant worded it, also what the person said, with all its data. */
export const orderOf = (m: Pick<Mission, 'goal' | 'words'>) => (m.words && m.words.trim() !== m.goal.trim() ? `${m.goal}\nCon las palabras de la persona: «${m.words}»` : m.goal);

export async function makePlan(m: Pick<Mission, 'id' | 'userId' | 'goal' | 'words' | 'photos'>): Promise<Plan> {
  const { usable, channels, mine, members, fresh, text } = await surroundings(m.userId);
  const photos = m.photos.length ? `\nFotos adjuntas para publicar: ${m.photos.length}` : '';
  const raw = await askJson(m.userId, answer, ANSWER, SYSTEM, `${text}${photos}\n\nEncargo:\n${orderOf(m)}${aboutHer(orderOf(m))}`, 'plan de un encargo', m.id);
  // "Los grupos de Revolico" are Facebook groups with that name. A small model takes them for the website.
  if (GROUPS_NAMED_REVOLICO.test(orderOf(m))) for (const s of raw.steps) if (['browse', 'by_hand'].includes(s.kind) && /^(https?:\/\/)?(www\.)?revolico\.com\/?$/i.test(s.url)) Object.assign(s, { kind: 'browse', url: '', place: 'Revolico', level: 'read' });
  return settlePlan(raw, usable.map((c) => ({ id: c.id, type: c.type, label: c.label, action: permissionsOf(c).action })), { mine, members, fresh, channels, usual: ordersCampaign(orderOf(m)) ? await usualPlaces(m.userId) : [], words: m.words ?? '', order: orderOf(m) });
}

const GROUPS_NAMED_REVOLICO = /\bgrupos?\b(?!.*revolico\.com)[^.\n]{0,40}\brevolico\b/is;

type Raw = z.infer<typeof answer>;
type Usable = { id: string; type: string; label: string; action: boolean };
type Group = { id: string; name: string; url: string; lastReviewAt?: Date | null };
/** What is known about the person's groups when the plan is made. */
export interface Groups {
  /** The ones that the model sees, with their code: g1, g2… */
  mine?: Group[];
  members?: Group[];
  /** Whether the list was read from Facebook not long ago. */
  fresh?: boolean;
  /** Their channels in Telegram, in the order of their codes: t1, t2… */
  channels?: Channel[];
  /** Where a campaign goes when they do not say it. */
  usual?: PlannedStep[];
  /** What the person wrote themselves, and the order as it reached the planner. */
  words?: string;
  order?: string;
}

/** First the ones that have gone longest without a look: if the day's limit comes, the next time it is their turn. */
export const oldestFirst = <T extends { lastReviewAt?: Date | null }>(groups: T[]): T[] => [...groups].sort((a, b) => (a.lastReviewAt?.getTime() ?? 0) - (b.lastReviewAt?.getTime() ?? 0));
/** One step for each group: if one cannot be read, the others can. */
export const readGroup = (g: Pick<Group, 'name' | 'url'>, instructions: string): PlannedStep => ({ kind: 'browse', title: `Leer ${g.name}`.slice(0, 150), level: 'read', input: { url: groupUrl(g.url) ?? g.url, site: FACEBOOK, instructions } });
export const tooMany = (n: number): Unsupported => ({ what: `Mirar ${n} grupos de una vez`, why: `Miro ${MAX_GROUPS} en cada encargo. Empiezo por los que llevan más tiempo sin mirar.`, instead: 'Pídemelo otra vez cuando termine y sigo con los demás.' });

const groupTo = (g: Group): NonNullable<StepInput['to']> => ({ type: 'facebook_group', id: g.id, name: g.name, url: groupUrl(g.url) ?? g.url });
const coded = (code: string, groups: Group[]) => groups[Number(/^g(\d+)$/.exec(code)?.[1]) - 1];

/**
 * The places where a step publishes. People name a group by a part of its name, and the model picks one: here it is
 * checked against what they wrote. One fits: that one. Several, and they spoke of all: all. Several, and they spoke of
 * one: a name without an address, and Juanita asks which.
 */
function destinations(s: Raw['steps'][number], { mine = [], members = mine, words = '', order = '' }: Groups): NonNullable<StepInput['to']>[] {
  if (/perfil|profile/i.test(s.connector) || /^(mi )?perfil$/i.test(s.place)) return [{ type: 'facebook_profile', name: 'Mi perfil' }];
  const url = groupUrl(s.url);
  const linked = url && members.find((g) => groupUrl(g.url) === url);
  // A link that the person gave leaves no doubt. One that the model took from the list is only its choice.
  if (url && (!linked || !order || order.includes(url))) return [linked ? groupTo(linked) : { type: 'facebook_group', url, ...(s.place ? { name: s.place.slice(0, 150) } : {}) }];
  const picked = coded(s.connector, mine) ?? linked;
  if (picked) {
    if (!order) return [groupTo(picked)];
    const said = meant(picked, words, members) ?? meant(picked, order, members);
    if (!said) return members.length > 1 && !speaksOfSeveral(words || order) ? [{ type: 'facebook_group', name: '', guess: picked.id }] : [groupTo(picked)];
    return said.groups.length === 1 || said.all ? said.groups.map(groupTo) : [{ type: 'facebook_group', name: said.name }];
  }
  if (!s.place) return [];
  const fit = groupsNamed(s.place, members);
  const all = !wordsOf(s.place).length || (fit.length > 0 && Boolean((meant(fit[0]!, words, members) ?? meant(fit[0]!, order, members))?.all));
  if (fit.length === 1 || (fit.length > 1 && all)) return fit.map(groupTo);
  return [{ type: 'facebook_group', name: s.place.slice(0, 150), ...(speaksOfAll(s.place, words || order) ? { all: true } : {}) }];
}
/** What is said of a channel and is not its name. */
const CHANNEL_WORDS = [/\bcanal(es)?\b/g, /\btele?gra[mn]\w*/g, /\b(chats?|grupos?)\b/g];
/** For a name that is not in the list yet: whether they said "los grupos de…". */
const speaksOfAll = (place: string, text: string) => !wordsOf(place).length || speaksOfSeveral(text, wordsOf(place));

/** Keeps what can be done, turns into manual what a site does not allow, and says what is left out. */
export function settlePlan(raw: Raw, connectors: Usable[], groups: Groups = {}): Plan {
  const { mine = [], members = mine, fresh = true, channels = [], usual = [], words = '', order = '' } = groups;
  const steps: PlannedStep[] = [];
  const unsupported: Unsupported[] = raw.unsupported.slice(0, 6).map((u) => ({ what: u.what.slice(0, 200), why: u.why.slice(0, 400), instead: u.instead.slice(0, 400) }));
  const leaveOut = (what: string, why: string, instead: string) => {
    if (!unsupported.some((u) => u.what === what)) unsupported.push({ what, why, instead });
  };
  const messages = asksForMessages(order);
  // Nothing else was asked for on Facebook: reading another page of it would be answering something else.
  const onlyMessages = messages && !asksForMore(order);
  const readChats = () => {
    if (!steps.some((x) => x.input.messages)) steps.push({ kind: 'browse', title: 'Mirar tus mensajes de Messenger', level: 'read', input: { url: CHATS_URL, site: FACEBOOK, messages: true, instructions: 'Di quién ha escrito, qué quiere y a quién conviene contestar.' } });
  };
  if (messages) {
    // What was ordered is in the plan even if the model says that it cannot be done.
    readChats();
    unsupported.splice(0, unsupported.length, ...unsupported.filter((u) => !/(leer|abrir|entrar|revisar|ver|mirar|acceder)\b.*(mess?enger|mensajes)|^\W*(mess?enger|mensajes)/i.test(u.what)));
  }
  // The same with WhatsApp.
  const inWhatsapp = mentionsWhatsapp(order);
  if (inWhatsapp) unsupported.splice(0, unsupported.length, ...unsupported.filter((u) => !(mentionsWhatsapp(u.what) && /\b(leer|abrir|entrar|revisar|ver|mirar|acceder|buscar|enviar|mandar|escribir|contestar|responder)\b/i.test(u.what) && !/\b(todos|todas|much[oa]s|mas[ao]|hora|más tarde|mañana)\b/i.test(u.what))));
  const readWhatsapp = (title = 'Mirar tu WhatsApp', instructions = '', chats: string[] = [], find: string[] = []) => {
    const before = steps.find((x) => x.kind === 'read_whatsapp');
    // One look does for everything that they want to know.
    if (before) Object.assign(before.input, { chats: [...new Set([...before.input.chats!, ...chats])], find: [...new Set([...before.input.find!, ...find])], instructions: [before.input.instructions, instructions].filter(Boolean).join(' ').slice(0, 1500) });
    else steps.push({ kind: 'read_whatsapp', title, level: 'read', input: { site: WHATSAPP, chats, find, unread: opensUnread(order), instructions: instructions || 'Di quién ha escrito, qué quiere y a quién conviene contestar.' } });
  };
  const postStatus = (title: string, message: string, instructions: string) => {
    if (steps.some((x) => x.kind === 'status_whatsapp')) return leaveOut(title, 'Subo un estado en cada encargo.', 'Pídeme el otro en un encargo aparte.');
    steps.push({ kind: 'status_whatsapp', title, level: 'execute', input: { site: WHATSAPP, ...(message ? { say: message.slice(0, 4000) } : {}), ...(instructions ? { instructions } : {}) } });
  };
  const namesOf = (s: Raw['steps'][number]) => [...new Set([...s.chats, ...(s.chats.length ? [] : [s.place])].map((c) => c.trim().slice(0, 100)).filter(Boolean))];
  const writes = (n = 0) => steps.filter((x) => x.kind === 'send_whatsapp').length + n;
  /** With one channel it is that one. With several, the one that they named. */
  const telegram = (title: string, code: string, place: string, instructions = '') => {
    if (!channels.length) return leaveOut(title, 'Todavía no tienes ningún canal de Telegram en Juanita.', 'Conéctalo en Conexiones → Telegram y pídemelo otra vez.');
    const picked = channels[Number(/^t(\d+)$/.exec(code)?.[1]) - 1];
    const said = CHANNEL_WORDS.reduce((s, w) => s.replace(w, ' '), plain(place)).trim();
    const named = said && wordsOf(said).length ? groupsNamed(said, channels) : [];
    const meantBy = picked && (meant(picked, words, channels) ?? meant(picked, order, channels));
    const all = /\b(?:mis|los|todos (?:mis|los)) canales\b/.test(plain(words || order));
    const to = channels.length === 1 ? channels : all ? channels : (meantBy?.groups ?? named);
    if (!to.length || (to.length > 1 && !all)) return leaveOut(title, `Tienes ${channels.length} canales de Telegram y no sé en cuál: ${channels.map((c) => c.name).slice(0, 8).join(', ')}.`, 'Pídemelo otra vez con el nombre del canal.');
    for (const c of to) if (!steps.some((x) => x.input.to?.id === c.id)) steps.push({ ...stepFor(channelTo(c)), input: { ...stepFor(channelTo(c)).input, ...(instructions && instructions !== title ? { instructions } : {}) } });
  };
  const connectorOf = (code: string) => connectors[Number(/^c(\d+)$/.exec(code)?.[1]) - 1] ?? connectors.find((c) => c.label === code);

  for (const s of raw.steps.slice(0, MAX_STEPS)) {
    const title = (s.title || s.instructions || 'Paso').slice(0, 150);
    const instructions = s.instructions.slice(0, 1500);
    const add = (kind: StepKind, level: PlannedStep['level'], input: StepInput) => steps.push({ kind, title, level, input });
    switch (s.kind) {
      case 'gather': {
        const sources = GATHER_SOURCES.filter((g) => s.sources.includes(g));
        if (sources.length) add('gather', 'read', { sources });
        break;
      }
      case 'check':
      case 'publish_page': {
        const c = connectorOf(s.connector);
        if (!c) leaveOut(title, 'Ese servicio no está conectado con Juanita.', 'Conéctalo en Conexiones y repite el encargo.');
        else if (s.kind === 'check') add('check', 'read', { connectorId: c.id });
        else if (c.type !== 'facebook_pages') leaveOut(title, `${c.label} no es una Página de Facebook.`, 'Juanita te deja el texto preparado para que lo publiques tú.');
        else if (!c.action) leaveOut(title, `${c.label} no tiene activado el permiso de acciones.`, 'Actívalo en Conexiones.');
        else add('publish_page', 'execute', { connectorId: c.id });
        break;
      }
      case 'publish_telegram':
        telegram(title, s.connector, s.place, instructions);
        break;
      case 'browse': {
        const at = !s.url || /^https?:\/\//i.test(s.url) ? s.url : `https://${s.url}`;
        if (at && inMessenger(at)) {
          if (mayMeanMessages(order)) readChats();
          else leaveOut(title, 'Tus mensajes solo los miro cuando me lo pides.', 'Dímelo con esas palabras: «mira mis mensajes de Messenger».');
          break;
        }
        if (onlyMessages && (!at || siteOf(at) === FACEBOOK)) break;
        if (at && /(^|\.)(whatsapp\.com|wa\.me)$/.test(siteOf(at) ?? '')) {
          if (inWhatsapp) readWhatsapp(undefined, instructions);
          else leaveOut(title, 'Tu WhatsApp solo lo miro cuando me lo pides.', 'Dímelo con esas palabras: «mira mis WhatsApp».');
          break;
        }
        // Their groups: by code, by address or by a word of their name. Reading one more does no harm, so nobody is asked.
        const link = groupHome(s.url);
        const one = coded(s.connector, mine) ?? (link && !order.includes(link) ? members.find((g) => groupUrl(g.url) === link) : undefined);
        const said = one && order ? (meant(one, words, members) ?? meant(one, order, members)) : null;
        if (one || (!s.url && s.place)) {
          const name = said?.name ?? s.place;
          const all = !one ? groupsNamed(s.place, members) : (said?.groups ?? [one]);
          // By a word of their name, and the list is old or has none like that: it is read first, and then she knows which ones they are.
          const byWord = !one || said?.all;
          if (!all.length || (byWord && !fresh)) {
            if (!steps.some((x) => x.input.groups !== undefined && plain(x.input.groups) === plain(name))) add('browse', 'read', { groups: name.slice(0, 150), site: FACEBOOK, instructions: instructions || title });
            break;
          }
          const known = new Set(steps.map((x) => x.input.url));
          for (const g of oldestFirst(all).slice(0, MAX_GROUPS)) {
            const reading = readGroup(g, instructions || title);
            if (!known.has(reading.input.url)) steps.push(reading);
          }
          if (all.length > MAX_GROUPS && !unsupported.some((u) => u.what === tooMany(all.length).what)) unsupported.push(tooMany(all.length));
          break;
        }
        const url = /^https?:\/\//i.test(s.url) ? s.url : `https://${s.url}`;
        const site = siteOf(url);
        const level = levelAllows(s.level, 'read') ? (s.level as SiteLevel) : 'read';
        const no = site && noAutomation(site, level);
        if (!site) leaveOut(title, 'No tengo la dirección de la web.', 'Repite el encargo con la dirección, por ejemplo tienda.com.');
        else if (no) {
          leaveOut(`Trabajar sola en ${site}`, no.reason, no.byHand);
          add('by_hand', 'manual', { url, site, instructions: instructions || title, capture: true });
        } else if (site === FACEBOOK && privateInFacebook(url)) leaveOut(title, 'Tus ajustes y pagos de Facebook no los abro.', 'Míralo tú allí.');
        else add('browse', level, { url, site, instructions: instructions || title });
        break;
      }
      case 'my_groups':
        if (!steps.some((x) => x.kind === 'my_groups')) add('my_groups', 'read', { url: MY_GROUPS_URL, site: FACEBOOK });
        break;
      case 'publish_facebook': {
        // "My status" with no word of Facebook is the one of WhatsApp: it does not end up in another place.
        if (onlyStatus(order, s.place) && !raw.steps.some((x) => x.kind === 'status_whatsapp')) {
          postStatus('Subir tu estado', '', instructions || title);
          break;
        }
        const places = destinations(s, groups);
        if (!places.length) leaveOut(title, 'No sé en qué sitio de Facebook publicarlo.', 'Dime el nombre del grupo, pega su enlace o di que es en tu perfil.');
        for (const to of places) {
          if (steps.some((x) => x.kind === 'publish_facebook' && JSON.stringify(x.input.to) === JSON.stringify(to))) continue;
          steps.push({ kind: 'publish_facebook', title: places.length > 1 ? `Publicar en ${to.name}`.slice(0, 150) : title, level: 'execute', input: { to } });
        }
        break;
      }
      case 'by_hand': {
        const url = /^https:\/\//i.test(s.url) && URL.canParse(s.url) ? s.url : undefined;
        if ((inWhatsapp || meansWhatsapp(order)) && mentionsWhatsapp(`${title} ${instructions} ${url ?? ''}`)) {
          leaveOut(title, 'En WhatsApp eso lo haces tú.', instructions !== title ? instructions : '');
          break;
        }
        // She reads them herself: nobody has to bring them to her. Answering is told at the end, without waiting for it.
        if (messages && /mess?enger|mensaj|\bchats?\b|contest|respond/i.test(`${title} ${instructions} ${url ?? ''}`)) {
          leaveOut(title, 'Contestar lo haces tú.', instructions !== title ? instructions : '');
          break;
        }
        add('by_hand', 'manual', { url, site: (url && siteOf(url)) || undefined, instructions: instructions || title, capture: true });
        break;
      }
      case 'read_whatsapp':
        // To post a status there is nothing to look at in their chats.
        if (speaksOfStatus(order) && !speaksOfChats(order) && !s.chats.length && !s.topics.length) break;
        if (inWhatsapp || meansWhatsapp(order) || (!messages && mayMeanMessages(order))) readWhatsapp(title, instructions, namesOf(s).slice(0, 8), s.topics.map((t) => t.trim().slice(0, 80)).filter(Boolean).slice(0, 3));
        else leaveOut(title, 'Tu WhatsApp solo lo miro cuando me lo pides.', 'Dímelo con esas palabras: «mira mis WhatsApp».');
        break;
      case 'send_whatsapp': {
        const to = namesOf(s);
        if (mentionsTelegram(order) && to.some((who) => /canal|tele?gra[mn]/i.test(who))) telegram(title, '', to.join(' '), s.message || instructions);
        else if (wantsStatus(order) && to.some((who) => /^(?:mi |tu |el )?(?:estados?|status)\b/i.test(who))) postStatus(title, s.message, instructions);
        else if (!inWhatsapp && ordersMessage(order) && !meansWhatsapp(order)) leaveOut(title, 'Yo solo escribo a la gente por WhatsApp.', 'Si es por ahí, dímelo así: «mándale un WhatsApp a…». En otro sitio lo mandas tú.');
        else if (asksForWhatsapp(order) && !ordersMessage(order)) leaveOut(title, 'No me pediste escribir a nadie.', 'Si quieres que lo haga, dímelo así: «dile a … que …».');
        else if (!to.length || /^(tod[oa]s?|mis contactos|mis clientes|varios)\b/i.test(to[0]!)) leaveOut(title, 'No sé a quién escribir.', `Dime sus nombres, hasta ${MAX_RECIPIENTS} en cada encargo.`);
        else {
          for (const who of to.slice(0, Math.max(0, MAX_RECIPIENTS - writes()))) {
            if (steps.some((x) => x.kind === 'send_whatsapp' && plain(x.input.chats![0]!) === plain(who))) continue;
            steps.push({ kind: 'send_whatsapp', title: to.length > 1 ? `Escribir a ${who}`.slice(0, 150) : title, level: 'execute', input: { site: WHATSAPP, chats: [who], ...(s.message ? { say: s.message.slice(0, 4000) } : {}), instructions: instructions || title } });
          }
          if (writes(to.length) > MAX_RECIPIENTS && to.some((who) => !steps.some((x) => x.kind === 'send_whatsapp' && x.input.chats![0] === who))) leaveOut(`Escribir a más de ${MAX_RECIPIENTS} personas`, 'WhatsApp bloquea los números que mandan mensajes en masa.', 'Pídemelo para los demás en otro encargo, o usa una lista de difusión en tu teléfono.');
        }
        break;
      }
      case 'status_whatsapp':
        // Without a clear order it is not thrown away: its step shows the text and waits for a yes.
        if (speaksOfStatus(order)) postStatus(title, s.message, instructions);
        else leaveOut(title, 'No vi que me hablaras de tu estado.', 'Si quieres que suba uno, dímelo así: «sube a mi estado que …».');
        break;
      case 'tidy_whatsapp': {
        const tidy = TIDY.find((t) => t === s.action);
        if (!tidy || !namesOf(s).length || !/archiv|fij|ancl|silenci|sonid|marc|pin|le[ií]d|mute|read/i.test(order)) leaveOut(title, 'No me dijiste qué chat ni qué hacer con él.', 'Dímelo así: «archiva el chat de …».');
        else for (const who of namesOf(s).slice(0, MAX_STEPS)) steps.push({ kind: 'tidy_whatsapp', title: namesOf(s).length > 1 ? `${title}: ${who}`.slice(0, 150) : title, level: 'execute', input: { site: WHATSAPP, chats: [who], tidy } });
        break;
      }
      case 'compare_groups':
        add('compare_groups', 'read', { topics: s.topics.map((t) => t.trim()).filter(Boolean).slice(0, 12), place: s.place.slice(0, 80) });
        break;
      case 'think':
        add('think', 'read', { instructions: instructions || title });
        break;
      case 'save':
        if ((SAVE_AS as readonly string[]).includes(s.save_as)) add('save', 'prepare', { saveAs: s.save_as as StepInput['saveAs'] });
        break;
    }
  }
  /** A campaign: one step writes a text for each place, and asks once for all of them. */
  function inSeveralPlaces() {
    const campaign = speaksOfCampaign(order);
    const channel = mentionsTelegram(order) && (campaign || ordersTelegram(order));
    if (campaign || channel) {
      // Places that they named and the model left out.
      if (channel && !steps.some((x) => x.kind === 'publish_telegram') && !unsupported.some((u) => /canal(es)? de telegram/i.test(u.why))) {
        unsupported.splice(0, unsupported.length, ...unsupported.filter((u) => !mentionsTelegram(u.what)));
        telegram('Publicar en Telegram', '', words || order);
      }
      if (campaign && speaksOfStatus(order) && !steps.some((x) => x.kind === 'status_whatsapp')) postStatus('Subir tu estado de WhatsApp', '', '');
    }
    let posts = steps.filter((x) => POSTS.includes(x.kind));
    const guess = !posts.length && usual.length > 0 && !unsupported.some((u) => /telegram|grupo|p[aá]gina|perfil|estado|facebook/i.test(u.what));
    if (guess) posts = usual;
    const kinds = new Set(posts.map((x) => x.kind));
    if (!posts.length || !(campaign || kinds.size > 1 || kinds.has('publish_telegram'))) return;
    const first = guess ? steps.length : steps.findIndex((x) => POSTS.includes(x.kind));
    // What was going to write the post is no longer needed. What was read before it is.
    let last = first;
    while (last > 0 && steps[last - 1]!.kind === 'think') last--;
    const rest = steps.slice(first).filter((x, i, all) => !POSTS.includes(x.kind) && !(x.kind === 'think' && all.slice(i + 1).some((y) => POSTS.includes(y.kind))));
    posts = posts.slice(0, MAX_PLACES).sort((a, b) => POSTS.indexOf(a.kind) - POSTS.indexOf(b.kind));
    if (kinds.size && steps.filter((x) => POSTS.includes(x.kind)).length > MAX_PLACES) leaveOut(`Más de ${MAX_PLACES} sitios`, `Escribo para ${MAX_PLACES} en cada campaña.`, 'Pídeme otra para los demás.');
    const title = posts.length > 1 || campaign ? 'Escribir la campaña' : 'Escribir la publicación';
    steps.splice(last, steps.length - last, { kind: 'campaign', title, level: 'read', input: guess ? { ask: 'guess' } : {} }, ...posts, ...rest);
  }

  // They asked to look there and the model left it out.
  if (wantsStatus(order)) {
    // The model said that a status cannot be posted. It can, now and with text or photos: not a video, nor at another time.
    const other = /v[ií]deo|audio|voz|enlace|link|\bhoras?\b|a las? \d|ma[nñ]ana|tarde|noche|lunes|martes|mi[eé]rcoles|jueves|viernes|s[aá]bado|domingo|program|cada|todos los|tomorrow|later|every|schedule/i;
    if (!steps.some((x) => x.kind !== 'think') && !other.test(order)) {
      unsupported.splice(0, unsupported.length, ...unsupported.filter((u) => !/\b(estados?|status)\b/i.test(u.what)));
      postStatus('Subir tu estado', '', order.slice(0, 1500));
    }
    if (steps.length && ordersStatus(order) && !steps.some((x) => x.kind === 'status_whatsapp') && !unsupported.some((u) => /\b(estados?|status)\b/i.test(u.what))) leaveOut('Subir tu estado de WhatsApp', 'Aquí solo va lo demás que pediste.', 'Pídemelo aparte: «sube a mi estado que …».');
  } else if (speaksOfStatus(order) && !speaksOfChats(order)) {
    if (!steps.length && !unsupported.length) leaveOut('Tu estado de WhatsApp', 'De los estados solo sé subir los tuyos, y no entendí qué quieres poner.', 'Dímelo así: «sube a mi estado que …».');
  } else if (asksForWhatsapp(order) && !steps.some((x) => x.kind.endsWith('_whatsapp'))) readWhatsapp();
  // What it reads comes already summed up.
  if (steps.length === 2 && steps[0]!.kind === 'read_whatsapp' && steps[1]!.kind === 'think') steps.pop();
  inSeveralPlaces();
  // A post needs somebody to write it, and a group known only by its name has to be looked for first.
  const publishes = steps.findIndex((x) => x.kind.startsWith('publish_'));
  if (publishes >= 0 && !steps.slice(0, publishes).some((x) => ['think', 'campaign'].includes(x.kind))) {
    steps.splice(publishes, 0, { kind: 'think', title: 'Escribir la publicación', level: 'read', input: { instructions: 'Escribe SOLO el texto final de la publicación que pide el encargo. Si la persona ya dio el texto, cópialo tal cual.' } });
  }
  // Which group it is has to be known before anything is written. The question comes first, and then she goes on alone.
  const unknown = steps.filter((x) => x.input.to?.type === 'facebook_group' && !x.input.to.url).map((x) => x.input.to!);
  for (const to of unknown.reverse()) steps.unshift({ kind: 'choose_group', title: (to.name ? `Saber en qué grupo de «${to.name}» publicar` : 'Saber en qué grupo publicar').slice(0, 150), level: 'read', input: { to } });
  if ((steps.some((x) => x.input.groups !== undefined) || unknown.some((to) => !groupsNamed(to.name ?? '', members).length)) && !steps.some((x) => x.kind === 'my_groups')) {
    steps.unshift({ kind: 'my_groups', title: 'Buscar tus grupos', level: 'read', input: { url: MY_GROUPS_URL, site: FACEBOOK } });
  }
  // What is left for the person at the end does not keep the result waiting: it is told together with it.
  while (steps.length > 1 && steps.at(-1)!.kind === 'by_hand') {
    const { title, input } = steps.pop()!;
    leaveOut(title, 'Eso lo haces tú.', [input.instructions !== title && input.instructions, input.url].filter(Boolean).join(' '));
  }
  const last = steps.at(-1);
  if (last?.kind === 'by_hand') last.input.capture = false;
  // Data without anybody to read it is not an answer, and neither are several pages read one by one.
  const readings = steps.filter((x) => x.kind === 'browse').length;
  if (last && (['gather', 'check'].includes(last.kind) || (last.kind === 'browse' && (readings > 1 || last.input.groups !== undefined)))) steps.push({ kind: 'think', title: 'Resumir lo encontrado', level: 'read', input: { instructions: 'Responde al encargo con los datos reunidos.' } });
  return { title: raw.title.slice(0, 120), understanding: raw.understanding.slice(0, 600), steps, unsupported };
}

/** Replaces the steps of a mission that has not started. */
export async function savePlan(missionId: string, plan: Plan) {
  await prisma.$transaction([
    prisma.missionStep.deleteMany({ where: { missionId } }),
    prisma.mission.update({
      where: { id: missionId, status: { notIn: [...MISSION_OVER, 'paused'] } },
      data: {
        title: plan.title,
        understanding: plan.understanding,
        unsupported: plan.unsupported as object[],
        steps: { create: plan.steps.map((s, position) => ({ position, kind: s.kind, title: s.title, level: s.level, input: s.input as object })) },
      },
    }),
  ]);
}
