import { z } from 'zod';
import type { Mission } from '../../generated/prisma/client.ts';
import { MISSION_OVER, SITE_LEVELS, STEP_KINDS, type SiteLevel, type StepKind } from '@marla/shared';
import { prisma } from '../../db.ts';
import { askJson } from '../../ai/complete.ts';
import { permissionsOf } from '../../connectors/base.ts';
import { list, shape, str } from '../ads.ts';
import { groupUrl } from '../communities.ts';
import { FACEBOOK, levelAllows, noAutomation, privateInFacebook, siteOf } from '../sites.ts';

/* Turns what the person asked for into a list of steps taken from a closed catalogue.
 * The model proposes; the rules below decide what is possible, how far each step goes and what is not. */

export const GATHER_SOURCES = ['tasks', 'groups', 'group_posts', 'ads', 'documents', 'connectors', 'approvals', 'notifications', 'schedules', 'missions'] as const;
export type GatherSource = (typeof GATHER_SOURCES)[number];
export const SAVE_AS = ['draft', 'tasks', 'groups'] as const;

/** Where Facebook lists the groups that a person is in. */
export const MY_GROUPS_URL = 'https://www.facebook.com/groups/joins/';

export interface StepInput {
  instructions?: string;
  sources?: GatherSource[];
  connectorId?: string;
  url?: string;
  site?: string;
  topics?: string[];
  place?: string;
  saveAs?: (typeof SAVE_AS)[number];
  /** By hand: whether what the person sees there is needed for the next steps. */
  capture?: boolean;
  /** Where to publish. With only a name, the group is looked for among the person's when the time comes. */
  to?: { type: 'facebook_group' | 'facebook_profile'; id?: string; name?: string; url?: string };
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
      }),
    )
    .min(1),
  unsupported: z.array(z.object({ what: z.string(), why: word, instead: word })).catch([]),
});
const oneOf = (values: readonly string[]) => ({ type: 'string', enum: [...values] });
const ANSWER = shape({
  title: str,
  understanding: str,
  steps: list(shape({ kind: oneOf(STEP_KINDS), title: str, instructions: str, url: str, level: oneOf(['', ...SITE_LEVELS]), sources: list(oneOf(GATHER_SOURCES)), connector: str, topics: list(str), place: str, save_as: oneOf(['', ...SAVE_AS]) })),
  unsupported: list(shape({ what: str, why: str, instead: str })),
});

const step = (s: Partial<Record<'kind' | 'title' | 'instructions' | 'url' | 'level' | 'connector' | 'place' | 'save_as', string>> & { sources?: string[]; topics?: string[] }) => ({
  kind: '', title: '', instructions: '', url: '', level: '', sources: [], connector: '', topics: [], place: '', save_as: '', ...s,
});

const SYSTEM = `Eres la planificadora de Juanita, una asistente personal. Conviertes un encargo en un plan corto de pasos (de 2 a 7). No haces el trabajo: solo el plan.

Tipos de paso, y no hay otros:
- gather: reunir datos que Juanita ya tiene. sources: tasks (tareas), groups (grupos de Facebook guardados), group_posts (publicaciones de grupos guardadas), ads (anuncios), documents, connectors, approvals (aprobaciones pendientes), notifications, schedules, missions (encargos).
- check: revisar un servicio conectado. connector: su código (c1, c2…).
- browse: Juanita trabaja en UNA web con el navegador. url: dirección completa con https://. level: read (solo leer), prepare (rellenar un formulario sin enviarlo) o execute (pulsar botones; cada uno pide aprobación). instructions: qué buscar o hacer allí.
- by_hand: algo que hace la persona. url: qué abrir. instructions: qué hacer allí, en segunda persona.
- compare_groups: comparar grupos de Facebook encontrados en pasos anteriores con los que la persona ya tiene. topics: temas. place: lugar.
- think: analizar, comparar, clasificar, resumir o redactar con los datos de los pasos anteriores. instructions: qué escribir.
- save: guardar el resultado del paso anterior en Juanita. save_as: draft (borrador), tasks (tareas) o groups (lista de grupos para unirse).
- my_groups: abrir en Facebook la lista de grupos de la persona y apuntarlos. Solo hace falta si nombra un grupo suyo que no está en la lista de abajo.
- publish_page: publicar en una Página de Facebook conectada el texto del último think. connector: su código (c1…).
- publish_facebook: publicar en un grupo donde la persona ya está, o en su perfil, el texto del último think con las fotos que adjuntó. connector: el código del grupo (g1, g2…) o "perfil". Si el grupo no tiene código, place: su nombre, o url: su enlace. Un paso por cada sitio.

Reglas:
- Facebook se lee con browse y level read: un grupo (su dirección), su inicio (https://www.facebook.com/) o la búsqueda de grupos (https://www.facebook.com/search/groups/?q=…). Nunca prepare ni execute.
- Unirse a grupos, comentar, reaccionar y escribir mensajes en Facebook lo hace la persona: by_hand.
- publish_facebook y publish_page: solo si el encargo pide publicar. Justo antes va un think que escribe SOLO el texto final de la publicación. Si pide leer antes en qué está la gente, el browse va primero.
- Instagram, WhatsApp y Revolico: nunca browse. Usa by_hand y pide lo que la persona vea allí.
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
})}`;

/** What Juanita has at hand, so that the plan only counts on things that exist. */
async function surroundings(userId: string) {
  const [connectors, sites, groups, devices] = await Promise.all([
    prisma.connectorAccount.findMany({ where: { userId, status: { in: ['connected', 'demo', 'error'] } }, orderBy: { createdAt: 'asc' } }),
    prisma.sitePermission.findMany({ where: { userId } }),
    prisma.facebookGroup.findMany({ where: { userId }, orderBy: { createdAt: 'asc' } }),
    prisma.browserDevice.count({ where: { userId, revokedAt: null } }),
  ]);
  const usable = connectors.filter((c) => permissionsOf(c).read && permissionsOf(c).ai);
  const mine = groups.filter((g) => g.membership === 'member').slice(0, 60);
  return {
    usable,
    mine,
    text: [
      `Servicios conectados: ${usable.map((c, i) => `c${i + 1} = ${c.label} (${c.type}${permissionsOf(c).action ? ', admite acciones' : ''})`).join('; ') || 'ninguno'}`,
      `Webs autorizadas para browse: ${sites.map((s) => `${s.site} (${s.level})`).join(', ') || 'ninguna todavía; se puede pedir permiso para una'}`,
      `Grupos de Facebook donde ya está: ${mine.map((g, i) => `g${i + 1} = ${g.name} (${g.url})`).join('; ') || 'ninguno apuntado todavía'}`,
      `Grupos por unirse: ${groups.filter((g) => g.membership !== 'member').length}`,
      `Navegador con la extensión: ${devices ? 'sí' : 'no conectado todavía'}`,
      `Fecha: ${new Date().toISOString().slice(0, 10)}`,
    ].join('\n'),
  };
}

/** What was asked for. If the assistant worded it, also what the person said, with all its data. */
export const orderOf = (m: Pick<Mission, 'goal' | 'words'>) => (m.words && m.words.trim() !== m.goal.trim() ? `${m.goal}\nCon las palabras de la persona: «${m.words}»` : m.goal);

export async function makePlan(m: Pick<Mission, 'id' | 'userId' | 'goal' | 'words' | 'photos'>): Promise<Plan> {
  const { usable, mine, text } = await surroundings(m.userId);
  const photos = m.photos.length ? `\nFotos adjuntas para publicar: ${m.photos.length}` : '';
  const raw = await askJson(m.userId, answer, ANSWER, SYSTEM, `${text}${photos}\n\nEncargo:\n${orderOf(m)}`, 'plan de un encargo', m.id);
  return settlePlan(raw, usable.map((c) => ({ id: c.id, type: c.type, label: c.label, action: permissionsOf(c).action })), mine);
}

type Raw = z.infer<typeof answer>;
type Usable = { id: string; type: string; label: string; action: boolean };
type Group = { id: string; name: string; url: string };
const plain = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();

/** The place that a step names, by its code, its link or its name. */
function destination(s: Raw['steps'][number], groups: Group[]): NonNullable<StepInput['to']> | null {
  if (/perfil|profile/i.test(s.connector) || /^(mi )?perfil$/i.test(s.place)) return { type: 'facebook_profile', name: 'Mi perfil' };
  const url = groupUrl(s.url);
  const g = groups[Number(/^g(\d+)$/.exec(s.connector)?.[1]) - 1] ?? groups.find((x) => (url && groupUrl(x.url) === url) || (s.place && plain(x.name) === plain(s.place)));
  if (g) return { type: 'facebook_group', id: g.id, name: g.name, url: groupUrl(g.url) ?? g.url };
  if (url) return { type: 'facebook_group', url, ...(s.place ? { name: s.place.slice(0, 150) } : {}) };
  return s.place ? { type: 'facebook_group', name: s.place.slice(0, 150) } : null;
}

/** Keeps what can be done, turns into manual what a site does not allow, and says what is left out. */
export function settlePlan(raw: Raw, connectors: Usable[], groups: Group[] = []): Plan {
  const steps: PlannedStep[] = [];
  const unsupported: Unsupported[] = raw.unsupported.slice(0, 6).map((u) => ({ what: u.what.slice(0, 200), why: u.why.slice(0, 400), instead: u.instead.slice(0, 400) }));
  const leaveOut = (what: string, why: string, instead: string) => {
    if (!unsupported.some((u) => u.what === what)) unsupported.push({ what, why, instead });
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
        if (!c) leaveOut(title, 'Ese servicio no está conectado con Juanita.', 'Conéctalo en Aplicaciones conectadas y repite el encargo.');
        else if (s.kind === 'check') add('check', 'read', { connectorId: c.id });
        else if (c.type !== 'facebook_pages') leaveOut(title, `${c.label} no es una Página de Facebook.`, 'Juanita te deja el texto preparado para que lo publiques tú.');
        else if (!c.action) leaveOut(title, `${c.label} no tiene activado el permiso de acciones.`, 'Actívalo en Aplicaciones conectadas.');
        else add('publish_page', 'execute', { connectorId: c.id });
        break;
      }
      case 'browse': {
        const url = /^https?:\/\//i.test(s.url) ? s.url : `https://${s.url}`;
        const site = siteOf(url);
        const level = levelAllows(s.level, 'read') ? (s.level as SiteLevel) : 'read';
        const no = site && noAutomation(site, level);
        if (!site) leaveOut(title, 'No tengo la dirección de la web.', 'Repite el encargo con la dirección, por ejemplo tienda.com.');
        else if (no) {
          leaveOut(`Trabajar sola en ${site}`, no.reason, no.byHand);
          add('by_hand', 'manual', { url, site, instructions: instructions || title, capture: true });
        } else if (site === FACEBOOK && privateInFacebook(url)) leaveOut(title, 'Tus mensajes, ajustes y pagos de Facebook no los abro.', 'Míralo tú allí.');
        else add('browse', level, { url, site, instructions: instructions || title });
        break;
      }
      case 'my_groups':
        if (!steps.some((x) => x.kind === 'my_groups')) add('my_groups', 'read', { url: MY_GROUPS_URL, site: FACEBOOK });
        break;
      case 'publish_facebook': {
        const to = destination(s, groups);
        if (!to) leaveOut(title, 'No sé en qué sitio de Facebook publicarlo.', 'Dime el nombre del grupo, pega su enlace o di que es en tu perfil.');
        else if (!steps.some((x) => x.kind === 'publish_facebook' && JSON.stringify(x.input.to) === JSON.stringify(to))) add('publish_facebook', 'execute', { to });
        break;
      }
      case 'by_hand': {
        const url = /^https:\/\//i.test(s.url) && URL.canParse(s.url) ? s.url : undefined;
        add('by_hand', 'manual', { url, site: (url && siteOf(url)) || undefined, instructions: instructions || title, capture: true });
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
  // A post needs somebody to write it, and a group known only by its name has to be looked for first.
  const publishes = steps.findIndex((x) => x.kind.startsWith('publish_'));
  if (publishes >= 0 && !steps.slice(0, publishes).some((x) => x.kind === 'think')) {
    steps.splice(publishes, 0, { kind: 'think', title: 'Escribir la publicación', level: 'read', input: { instructions: 'Escribe SOLO el texto final de la publicación que pide el encargo. Si la persona ya dio el texto, cópialo tal cual.' } });
  }
  if (steps.some((x) => x.input.to && x.input.to.type === 'facebook_group' && !x.input.to.url) && !steps.some((x) => x.kind === 'my_groups')) {
    steps.unshift({ kind: 'my_groups', title: 'Buscar ese grupo entre los tuyos', level: 'read', input: { url: MY_GROUPS_URL, site: FACEBOOK } });
  }
  // Something done by hand at the very end brings nothing for later: the person only says that it is done.
  const last = steps.at(-1);
  if (last?.kind === 'by_hand') last.input.capture = false;
  // Data without anybody to read it is not an answer.
  if (last && ['gather', 'check'].includes(last.kind)) steps.push({ kind: 'think', title: 'Resumir lo encontrado', level: 'read', input: { instructions: 'Responde al encargo con los datos reunidos.' } });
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
